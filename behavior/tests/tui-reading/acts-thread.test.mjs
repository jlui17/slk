import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { conversationPane, cursorLink, drafts, focus, mode, of, panes, permalink, ready, sidebarPane, threadPane, workspace } from './acts-terminal.mjs';

// A channel whose messages each hold one link of their own (m/…), so
// that o tells which one the cursor is on, with one thread in it.
const atrium = () => ({
  id: 'C0ATRIUM',
  name: 'atrium',
  messages: [
    { from: 'ben', text: 'The kiosk screens arrive on Thursday, see <https://example.com/m/screens>.' },
    {
      from: 'cleo',
      text: 'Who is on site to sign for the delivery? <https://example.com/m/delivery>',
      replies: [
        { from: 'ben', text: 'I can be there from nine, <https://example.com/m/nine>.' },
        { from: 'ana', text: 'I will bring the mounting kit, <https://example.com/m/kit>.' },
        { from: 'cleo', text: 'Then I will book the lift, <https://example.com/m/lift>.' },
      ],
    },
    { from: 'ben', text: 'The floor plan is at <https://example.com/m/plan>.' },
  ],
});
// A channel with one thread longer than its pane: forty replies.
const survey = () => ({
  id: 'C0SURVEY',
  name: 'survey',
  messages: [
    { from: 'cleo', text: 'Site survey notes go in this thread, <https://example.com/m/survey>.', replies: Array.from({ length: 40 }, (_, i) => ({ from: i % 2 ? 'ben' : 'cleo', text: `Survey note ${i + 1}, <https://example.com/n/${i + 1}>.` })) },
    { from: 'ben', text: 'Nobody has answered this one, <https://example.com/m/quiet>.' },
  ],
});
const launch = () => ({ id: 'C0LAUNCH', name: 'launch', messages: [{ from: 'cleo', text: 'Launch checklist is ready for review.' }] });

const text = (pane) => (pane ? pane.rows.join('\n') : '');
const thread = (s) => text(threadPane(s));
// The two layouts of an open thread.
const beside = (s) => Boolean(threadPane(s) && conversationPane(s));
const zoomed = (s) => Boolean(threadPane(s) && !conversationPane(s));
// windowEdges is where the windows of the conversation, drawn one under
// the other, start and end: the columns of the first, and the rows of
// each one's top and bottom border.
const windowEdges = (s) => {
  const pane = conversationPane(s);
  if (!pane) return undefined;
  const edge = (line) => (/[╭┏]/.test(line[pane.from] || '') ? 'top' : /[╰┗]/.test(line[pane.from] || '') ? 'bottom' : '');
  return { columns: [pane.from, pane.to], rows: s.split('\n').flatMap((line, i) => (edge(line) ? [`${edge(line)} at row ${i}`] : [])) };
};
const windows = (s) => (windowEdges(s)?.rows || []).filter((row) => row.startsWith('top')).length;

// started is slk on the first channel given, the cursor on its newest
// message, with a browser that records what o hands it.
async function started(t, ...channels) {
  const w = await world(t, { workspace: workspace(...channels) });
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(tui, channels[0].messages.at(-1).text.split(/,| </)[0]);
  return { w, tui, browser };
}

// inThread is slk on #atrium with the thread of cleo's question open
// beside it, the focus in the thread and its cursor on the parent.
async function inThread(t) {
  const { w, tui, browser } = await started(t, atrium(), launch());
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => beside(s) && focus(s) === 'thread' && /Then I will book the lift/.test(thread(s)), 'the thread open beside its conversation, with the focus');
  const [, parent] = w.workspace.history('atrium');
  return { w, tui, browser, parent };
}

behavior('tui-reading/thread-header', 'the first row of a thread\'s pane reads "# <conversation> › Thread" at the left and "esc close" at the right, without the author or the reply count; in a narrower pane the hint drops first and then the conversation\'s name is cut with "…", and "Thread" is kept', async (t) => {
  const w = await world(t, { workspace: workspace({ id: 'C0ROLLOUT', name: 'kiosk-rollout-planning-and-site-surveys', messages: [{ from: 'ben', text: 'Which sites?', replies: [{ from: 'ana', text: 'The first three.' }] }] }) });
  // header is the first row of the thread's pane in a terminal that wide.
  const header = async (cols) => {
    const tui = await w.terminal({ cols });
    // A narrow terminal cuts the status bar short: the message, with its author's name, is the sign that slk is ready.
    await tui.until((s) => /ben {2}/.test(s) && s.includes('Which sites?'), `the conversation in a terminal ${cols} cells wide`);
    await tui.keys('Enter');
    const pane = threadPane(await tui.until((s) => /The first three\./.test(thread(s)), `the thread open in a terminal ${cols} cells wide`));
    await tui.keys('Escape');
    await tui.until((s) => !threadPane(s), 'the thread closed');
    await tui.stop();
    return { row: pane.rows[0], width: pane.to - pane.from - 2 };
  };

  const wide = await header(160);
  assert.match(wide.row, /^# kiosk-rollout-planning-and-site-surveys › Thread {2,}esc close$/, 'the conversation and "Thread" at the left, the hint at the right');
  assert.equal(wide.row.length, wide.width, 'the hint ends at the pane\'s right edge');
  assert.doesNotMatch(wide.row, /ben|repl/, 'neither the author nor the reply count');

  const narrower = await header(90);
  assert.equal(narrower.row, '# kiosk-rollout-planning-and-site-surveys › Thread', 'the hint drops first, the name whole');

  const narrow = await header(70);
  assert.match(narrow.row, /^# kiosk-rollout-\S*… › Thread$/, 'the conversation\'s name cut with "…", "Thread" kept');
  assert.ok(narrow.row.length <= narrow.width, 'the row fits its pane');
});

behavior('tui-reading/thread-parent-and-replies-line', 'a thread\'s pane draws the parent first with its date on its name row, under it a line "N replies" ("1 reply"), then the replies with a day divider only where a reply\'s day differs from the one before it (the parent\'s for the first); a thread with no replies reads "No replies yet" and has no such line', async (t) => {
  const day = 86400;
  const hourAgo = Math.floor(Date.now() / 1000) - 3600;
  const at = (seconds) => ({ ts: `${seconds}.000100` });
  const { tui } = await started(t, {
    id: 'C0DATES',
    name: 'dates',
    messages: [
      {
        from: 'cleo',
        text: 'When is the survey, <https://example.com/m/when>?',
        slack: at(hourAgo - 2 * day),
        replies: [
          { from: 'ben', text: 'Asked the same day.', slack: at(hourAgo - 2 * day + 60) },
          { from: 'ana', text: 'Answered a day later.', slack: at(hourAgo - day) },
          { from: 'cleo', text: 'Confirmed today.' },
        ],
      },
      { from: 'ben', text: 'Nobody has answered this one.' },
      { from: 'ben', text: 'One answer here.', replies: [{ from: 'ana', text: 'The only answer.' }] },
    ],
  });
  // flow is the pane's rows that are drawn, without the message bar.
  const flow = (s) => threadPane(s).rows.map((row) => row.replace(/^▌/, '').trim()).filter(Boolean);
  const closed = async () => {
    await tui.keys('Escape');
    await tui.until((s) => !threadPane(s) && focus(s) === 'conversation', 'the thread closed');
  };

  // One reply.
  await tui.keys('Enter');
  let screen = await tui.until((s) => /The only answer\./.test(thread(s)), 'the thread with one reply');
  assert.ok(flow(screen).some((row) => /^1 reply ─+$/.test(row)), `"1 reply" under the parent of a thread with one reply. The thread:\n${thread(screen)}`);
  await closed();

  // No replies.
  await tui.keys('k');
  await tui.keys('Enter');
  screen = await tui.until((s) => /Nobody has answered this one\./.test(thread(s)), 'the thread of the message with no replies');
  assert.ok(flow(screen).includes('No replies yet'), `"No replies yet". The thread:\n${thread(screen)}`);
  assert.ok(!flow(screen).some((row) => /repl(y|ies) ─/.test(row)), 'no replies line while there are none');
  await closed();

  // Replies over three days. The conversation names the parent's day in
  // its own divider.
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => /Confirmed today\./.test(thread(s)) && focus(s) === 'thread', 'the thread with replies over three days');
  await tui.keys('j');
  screen = await tui.until((s) => /^\d+:\d\d ben {2}\w{3} \w{3} \d+, /.test(flow(s)[5] || ''), 'the cursor on the first reply, which shows its full time');
  const parentsDay = text(conversationPane(screen)).match(/── (.+?) ──/)[1];
  const rows = flow(screen);
  assert.match(rows[2], new RegExp(`^\\d+:\\d\\d cleo {2}${parentsDay}$`), `the parent first, its day (${parentsDay}) on its name row. The thread:\n${thread(screen)}`);
  assert.match(rows[3], /^When is the survey, https:\/\/example\.com\/m\/when\?$/);
  assert.deepEqual(
    rows.slice(4, -1).map((row) => row.replace(/^\d+:\d\d (\w+)( {2}.*)?$/, '$1:').replace(/^── .+ ──$/, '(a day divider)').replace(/^(\d+ replies) ─+$/, '$1')),
    ['3 replies', 'ben:', 'Asked the same day.', '(a day divider)', 'ana:', 'Answered a day later.', '(a day divider)', 'cleo:', 'Confirmed today.'],
    'the replies line, then the replies, a divider only before a reply of another day than the one before it',
  );
});

behavior('tui-reading/t-zooms-the-thread', 't with a thread open beside its conversation gives the thread the whole room right of the sidebar and draws no conversation, with the focus on the thread though it was on the conversation; a second t puts them side by side again; closing the thread ends the zoom, t with no thread open does nothing, a window split keeps its size across a zoom, and with full screen (f) as well the thread fills the terminal', async (t) => {
  const { tui } = await inThread(t);
  await tui.keys('BTab');
  const side = await tui.until((s) => focus(s) === 'conversation', 'the focus on the conversation');
  const [sidebar, conversation, threadBeside] = panes(side);

  await tui.keys('t');
  const zoom = await tui.until((s) => zoomed(s), 'the thread drawn with no conversation beside it');
  assert.equal(panes(zoom).length, 2, 'the sidebar and the thread are all that is drawn');
  assert.deepEqual([sidebarPane(zoom).from, sidebarPane(zoom).to], [sidebar.from, sidebar.to], 'the sidebar stays where it was');
  assert.deepEqual([threadPane(zoom).from, threadPane(zoom).to], [conversation.from, threadBeside.to], 'the thread takes the room of the conversation and its own');
  assert.equal(focus(zoom), 'thread', 'the focus moved from the conversation to the thread');

  await tui.keys('t');
  const again = await tui.until((s) => beside(s), 'the thread beside its conversation again after a second t');
  assert.deepEqual(panes(again).map((p) => [p.from, p.to]), [sidebar, conversation, threadBeside].map((p) => [p.from, p.to]), 'the three panes where they were');

  // Closing the zoomed thread ends the zoom: opened again, it is beside
  // its conversation.
  await tui.keys('t');
  await tui.until((s) => zoomed(s), 'the thread zoomed again');
  await tui.keys('Escape');
  await tui.until((s) => !threadPane(s) && conversationPane(s), 'the thread closed, the conversation drawn');
  await tui.keys('Enter');
  await tui.until((s) => beside(s), 'the thread beside its conversation when it opens again: closing it ended the zoom');

  // With no thread open t does nothing, now or to the next thread.
  await tui.keys('Escape');
  await tui.until((s) => !threadPane(s) && conversationPane(s), 'the thread closed again');
  await tui.keys('t');
  await stays(async () => { const s = await tui.screen(); return !threadPane(s) && Boolean(conversationPane(s)); }, 'the conversation alone after t with no thread open', 1000);
  await tui.keys('Enter');
  await tui.until((s) => beside(s), 'the next thread beside its conversation: t with no thread open did nothing');

  // A window split keeps its size across a zoom.
  await tui.keys('BTab');
  await tui.until((s) => focus(s) === 'conversation', 'the focus on the conversation again');
  await tui.keys('C-w', 's');
  const two = await tui.until((s) => beside(s) && windows(s) === 2, 'the conversation split into two windows, beside the thread');
  await tui.keys('t');
  await tui.until((s) => zoomed(s), 'the thread zoomed over the split conversation');
  await tui.keys('t');
  const back = await tui.until((s) => beside(s), 'the thread beside the split conversation again');
  assert.deepEqual(windowEdges(back), windowEdges(two), 'the two windows have the sizes they had before the zoom');

  // Zoomed and full screen: the thread is the one pane drawn.
  await tui.keys('t');
  await tui.until((s) => zoomed(s), 'the thread zoomed once more');
  await tui.keys('f');
  const full = await tui.until((s) => panes(s).length === 1 && threadPane(s), 'the thread alone on the screen after f');
  assert.ok(threadPane(full).from <= 1 && threadPane(full).to >= threadBeside.to, 'the thread fills the terminal from its left edge to its right');
});

behavior('tui-reading/zoomed-focus-skips-the-hidden-pane', 'with a thread zoomed, Tab and Shift+Tab move the focus between the sidebar and the thread and never to the conversation, which is not drawn; a window split made then leaves the focus on the thread; i typed with the focus on the sidebar types into the thread\'s box, Esc leaves the focus on the thread, and with the sidebar hidden the focus is on the thread and stays there', async (t) => {
  const { w, tui, parent } = await inThread(t);
  await drafts(w);
  await tui.keys('t');
  await tui.until((s) => zoomed(s) && focus(s) === 'thread', 'the thread zoomed, with the focus');

  // A window split made while zoomed: the new window is the
  // conversation's, which is not drawn, and the focus stays on the thread.
  await tui.keys('C-w', 's');
  await stays(async () => { const s = await tui.screen(); return zoomed(s) && focus(s) === 'thread'; }, 'the focus on the zoomed thread after a window split (Ctrl+W s)', 1000);
  // The split was made: beside the thread, the conversation has two windows.
  await tui.keys('t');
  const split = await tui.until((s) => beside(s) && windows(s) === 2, 'the conversation in two windows once t puts it beside the thread: the split was made while zoomed');
  assert.equal(focus(split), 'thread', 'the focus is on the thread still, with the split conversation drawn');
  await tui.keys('t');
  await tui.until((s) => zoomed(s) && focus(s) === 'thread', 'the thread zoomed again, with the focus');

  for (const [key, name, want] of [['Tab', 'Tab', 'sidebar'], ['Tab', 'Tab', 'thread'], ['BTab', 'Shift+Tab', 'sidebar'], ['BTab', 'Shift+Tab', 'thread'], ['BTab', 'Shift+Tab', 'sidebar']]) {
    await tui.keys(key);
    await tui.until((s) => zoomed(s) && focus(s) === want, `the focus on the ${want} after ${name}`);
  }

  // The focus is on the sidebar: i types into the thread's box, the one
  // box drawn, and Esc leaves the focus on the thread.
  await tui.keys('i');
  await tui.until((s) => mode(s) === 'INSERT', 'insert mode');
  await tui.type('On my way');
  await tui.until((s) => /On my way/.test(thread(s)), 'the text typed after i, in the thread\'s box');
  await tui.keys('Escape');
  await tui.until((s) => mode(s) === 'NORMAL' && zoomed(s) && focus(s) === 'thread', 'the focus on the thread after Esc');

  // The sidebar is hidden while it has the focus: the thread gets it.
  await tui.keys('Tab');
  await tui.until((s) => focus(s) === 'sidebar', 'the focus on the sidebar again');
  await tui.keys('C-b');
  await tui.until((s) => panes(s).length === 1 && focus(s) === 'thread', 'the thread alone on the screen with the focus, once the sidebar is hidden');
  await tui.keys('Tab');
  await stays(async () => focus(await tui.screen()) === 'thread', 'the focus on the thread after Tab with the sidebar hidden', 1000);

  // What was typed goes out as a reply of the thread.
  await tui.keys('i');
  await tui.until((s) => mode(s) === 'INSERT', 'insert mode again');
  await tui.keys('Enter');
  const sent = await w.slack.until(() => of(w.slack.requests, 'chat.postMessage')[0], 'the typed message sent');
  assert.equal(sent.fields.text, 'On my way');
  assert.equal(sent.fields.thread_ts, parent.ts, 'it is sent as a reply of the thread');
});

behavior('tui-reading/zoom-lifts-for-a-list-view', 'opening the Threads, Drafts or Activity view from a zoomed thread ends the zoom and draws the view with the focus on it, and a thread opened from the Threads view and zoomed covers the threads list', async (t) => {
  const w = await world(t, { workspace: workspace(atrium(), launch()) });
  const [, parent] = w.workspace.history('atrium');
  // Slack's Threads view: the reader follows the thread of cleo's question.
  await w.slack.answer('subscriptions.thread.getView', () => ({ ok: true, total_unread_replies: 0, new_threads_count: 0, has_more: false, threads: [{ root_msg: { ...parent, channel: 'C0ATRIUM', last_read: parent.latest_reply, subscribed: true }, latest_replies: w.workspace.thread('atrium', parent.ts).slice(-1) }] }));
  const tui = await w.terminal();
  await ready(tui, 'The floor plan is at');
  // list is the pane between the sidebar and the thread, when it is a
  // list view's and not the conversation's.
  const list = (s) => (conversationPane(s) ? undefined : panes(s).find((p) => p !== undefined && p.from !== sidebarPane(s)?.from && p.from !== threadPane(s)?.from));
  // zoom opens the thread of cleo's question from #atrium and zooms it.
  const zoom = async () => {
    await tui.keys('Enter');
    await tui.until((s) => beside(s) && focus(s) === 'thread', 'the thread open beside #atrium');
    await tui.keys('t');
    await tui.until((s) => zoomed(s) && focus(s) === 'thread', 'the thread zoomed');
  };
  // atrium goes back to #atrium by its row of the sidebar, the row
  // above the last.
  const atriumAgain = async () => {
    for (let i = 0; i < 3 && focus(await tui.screen()) !== 'sidebar'; i++) {
      const before = focus(await tui.screen());
      await tui.keys('BTab');
      await tui.until((s) => focus(s) !== before, 'the focus moved by Shift+Tab');
    }
    await tui.keys('G');
    await tui.keys('k');
    await tui.keys('Enter');
    await tui.until((s) => conversationPane(s) && !threadPane(s) && focus(s) === 'conversation', '#atrium again, with no thread open');
  };
  await tui.keys('k');

  // Activity.
  await zoom();
  await tui.keys('C-a');
  let screen = await tui.until((s) => /no activity/.test(text(list(s))) && focus(s) === 'other', 'the Activity view drawn with the focus on it: the zoom ended');
  await atriumAgain();

  // Threads, by its row of the sidebar.
  await zoom();
  await tui.keys('Tab');
  await tui.until((s) => focus(s) === 'sidebar', 'the focus on the sidebar');
  await tui.keys('g', 'g');
  await tui.keys('Enter');
  screen = await tui.until((s) => /3 replies · last by cleo/.test(text(list(s))) && focus(s) === 'other', 'the Threads view drawn with the focus on it: the zoom ended');

  // A thread opened from the Threads view and zoomed covers the list.
  await tui.keys('Enter');
  await tui.until((s) => threadPane(s) && focus(s) === 'thread' && list(s), 'the thread opened from the Threads view, beside the list');
  await tui.keys('t');
  screen = await tui.until((s) => panes(s).length === 2 && threadPane(s) && sidebarPane(s), 'the zoomed thread over the threads list');
  assert.equal(list(screen), undefined, 'the threads list is not drawn');
  await atriumAgain();

  // Drafts, by its row of the sidebar.
  await zoom();
  await tui.keys('Tab');
  await tui.until((s) => focus(s) === 'sidebar', 'the focus on the sidebar');
  await tui.keys('g', 'g');
  await tui.keys('j');
  await tui.keys('Enter');
  await tui.until((s) => list(s) && focus(s) === 'other' && !/3 replies · last by cleo/.test(text(list(s))), 'the Drafts view drawn with the focus on it: the zoom ended');
});

behavior.todo('tui-reading/arrival-behind-a-zoomed-thread-stays-unread', 'a message that arrives in a conversation while a zoomed thread covers it is not marked read: slk sends no conversations.mark for it', 'needs the terminal to report its focus: inside tmux slk marks an arrival read only after the terminal has reported a focus change, and the harness\'s tmux reports none, so slk marks no arrival here, drawn or not, and the missing conversations.mark cannot be seen to fail');

behavior('tui-reading/gg-selects-the-parent', 'g g in a thread, side by side or zoomed, puts the cursor on the parent, the thread\'s topmost row, and scrolls it into view', async (t) => {
  const { tui, browser } = await started(t, survey(), launch());
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => beside(s) && focus(s) === 'thread' && /40 replies/.test(thread(s)), 'the long thread open, with the focus');

  for (const layout of ['side by side', 'zoomed']) {
    if (layout === 'zoomed') {
      await tui.keys('t');
      await tui.until((s) => zoomed(s), 'the thread zoomed');
    }
    await tui.keys('G');
    await tui.until((s) => /Survey note 40,/.test(thread(s)) && !/Site survey notes go in this thread/.test(thread(s)), `the newest reply on screen and the parent scrolled away (${layout})`);
    assert.equal(await cursorLink(tui, browser), 'https://example.com/n/40', 'G put the cursor on the newest reply');
    await tui.keys('g', 'g');
    await tui.until((s) => /Site survey notes go in this thread/.test(thread(s)), `the parent scrolled into view after g g (${layout})`);
    assert.equal(await cursorLink(tui, browser), 'https://example.com/m/survey', `the cursor is on the parent after g g (${layout})`);
  }
});

behavior('tui-reading/live-reply-keeps-the-readers-place', 'a reply that arrives while the cursor is on an older reply leaves the cursor and the scroll position where they were; with the cursor on the newest reply, or in a thread with no replies, the cursor follows to the new reply; and a reply slk already shows is not added twice', async (t) => {
  const { w, tui, browser } = await started(t, survey(), launch());
  const [quiet, parent] = w.workspace.history('survey');
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => beside(s) && focus(s) === 'thread' && /40 replies/.test(thread(s)), 'the long thread open, with the focus');

  // The cursor on the second reply; the newest is far below the pane.
  await tui.keys('j');
  await tui.keys('j');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/n/2');
  const rows = (s) => threadPane(s).rows.filter((row) => !/\d+ replies ─/.test(row));
  const before = rows(await tui.screen());
  await w.workspace.post('survey', { from: 'ben', text: 'A late note, <https://example.com/n/late>.', thread: parent.ts });
  // The conversation counts the reply under the parent wherever the thread is scrolled to.
  const after = await tui.until((s) => s.includes('[41 replies'), 'the conversation counting 41 replies under the parent');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/n/2', 'the cursor still on the reply it was on');
  assert.deepEqual(rows(after), before, 'the thread scrolled to where it was');

  // On the newest reply the cursor follows.
  await tui.keys('G');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/n/late');
  const followed = await w.workspace.post('survey', { from: 'cleo', text: 'A later note, <https://example.com/n/later>.', thread: parent.ts });
  await tui.until((s) => /A later note,/.test(thread(s)), 'the new reply on screen');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/n/later', 'the cursor followed from the newest reply to the new one');

  // Slack sends that reply once more, then a new one: it shows once.
  await w.slack.send({ ...followed, channel: 'C0SURVEY', event_ts: followed.ts, channel_type: 'channel', suppress_notification: false });
  await w.workspace.post('survey', { from: 'ben', text: 'The last note, <https://example.com/n/last>.', thread: parent.ts });
  const twice = await tui.until((s) => /The last note,/.test(thread(s)), 'the reply after the repeated one');
  assert.equal(thread(twice).match(/A later note,/g).length, 1, 'the repeated reply is drawn once');
  await tui.keys('g', 'g');
  await tui.until((s) => /43 replies/.test(thread(s)), 'the thread counting 43 replies: the repeated one is counted once');

  // A thread with no replies: the cursor follows to its first.
  await tui.keys('Escape');
  await tui.until((s) => !threadPane(s), 'the thread closed');
  await tui.keys('j');
  await tui.keys('Enter');
  await tui.until((s) => /No replies yet/.test(thread(s)) && focus(s) === 'thread', 'the thread with no replies, with the focus');
  await w.workspace.post('survey', { from: 'cleo', text: 'I will take it, <https://example.com/n/first>.', thread: quiet.ts });
  await tui.until((s) => /I will take it,/.test(thread(s)), 'the first reply on screen');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/n/first', 'the cursor followed to the first reply');
});

behavior('tui-reading/thread-reload-keeps-the-cursor', 'when a thread is loaded again (the read of its replies after it opens, a reload, a reconnect) the cursor stays on the message it was on, and a thread opened by a link to a reply puts the cursor on that reply and does not pull it back there on a later reload once the user has moved', async (t) => {
  const { w, tui, browser, parent } = await inThread(t);
  // Slack's thread gains replies that no event tells slk of: only a read
  // of the thread brings one, so a reply on screen says that read landed.
  const late = [];
  await w.slack.adjust('conversations.replies', (standard) => ({ ...standard, messages: [...standard.messages, ...late] }));
  const newest = w.workspace.thread('atrium', parent.ts).at(-1);
  // loadedAgain has Slack hold one more reply, acts, and waits for it.
  const loadedAgain = async (act, what) => {
    const n = late.length + 1;
    late.push({ ...newest, ts: `${Number(newest.ts.split('.')[0]) + n}.000100`, text: `Late note ${n}, <https://example.com/m/late${n}>.` });
    await act();
    await tui.until((s) => /● Connected/.test(s) && new RegExp(`Late note ${n},`).test(thread(s)), `the thread read again by ${what}: the reply only that read brings, on screen`);
  };

  // The thread opened with the cursor on its parent and its replies were
  // read after that, which is a load: they are on screen.
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/delivery', 'after the read of its replies, the cursor is on the parent, where the thread opened with it');
  await tui.keys('j');
  await tui.keys('j');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/kit', 'j twice puts the cursor on the second reply');
  await loadedAgain(() => tui.keys('C-r'), 'a reload');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/kit', 'after the reload, the cursor is on the reply it was on');
  await loadedAgain(() => w.slack.dropSockets(), 'a reconnect');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/kit', 'after the reconnect, the cursor is on the reply it was on');

  // The thread opened by a link to its first reply.
  await tui.keys('Escape');
  await tui.until((s) => !threadPane(s) && focus(s) === 'conversation', 'the thread closed');
  const reply = w.workspace.thread('atrium', parent.ts)[1];
  await w.workspace.post('atrium', { from: 'cleo', text: `See the reply: <${permalink(w.workspace.channel('atrium'), reply)}>` });
  await tui.until((s) => /See the reply:/.test(text(conversationPane(s))), 'the message that links to the reply');
  await tui.keys('G');
  await tui.keys('o');
  await tui.until((s) => /Then I will book the lift/.test(thread(s)) && focus(s) === 'thread', 'the thread of the linked reply, with the focus');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/nine', 'the cursor is on the linked reply');
  await tui.keys('j');
  await tui.keys('j');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/lift', 'j twice from the linked reply puts the cursor on the third reply');
  await loadedAgain(() => tui.keys('C-r'), 'a reload of the thread opened by a link');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/lift', 'the reload did not pull the cursor back to the linked reply');
});

behavior('tui-reading/deleted-thread-closes', 'when Slack answers a read of the open thread with thread_not_found, the thread pane closes and slk shows the conversation', async (t) => {
  const { w, tui } = await inThread(t);
  await w.slack.answer('conversations.replies', () => ({ ok: false, error: 'thread_not_found' }));
  await tui.keys('C-r');
  await tui.until((s) => !threadPane(s) && conversationPane(s) && /The floor plan is at/.test(text(conversationPane(s))), 'the thread pane closed and the conversation shown');
});
